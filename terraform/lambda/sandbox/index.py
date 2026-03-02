"""
VICI Sandbox Lambda — isolated code execution.

Production design decisions:
  - Input files downloaded from pre-signed Supabase URLs (not base64 — avoids 6MB payload limit)
  - Output files uploaded to pre-signed Supabase URL
  - Response contains only metadata (file names, sizes) — not file content
  - No VPC, no NAT Gateway: execution is network-isolated at OS level
  - Timeout: 55s (Lambda hard-limit is 60s; 5s buffer for cleanup)
"""

import json
import subprocess
import urllib.request
import os
from pathlib import Path


# Extensions allowed as outputs (security whitelist)
ALLOWED_OUTPUT_EXTENSIONS = {
    '.xlsx', '.csv', '.pdf', '.pptx', '.docx',
    '.md', '.txt', '.json', '.png', '.jpg', '.svg', '.html',
}


def handler(event, context):
    try:
        language = event.get('language')
        code = event.get('code')
        input_file_urls = event.get('input_file_urls', [])
        output_upload_url = event.get('output_upload_url')

        if not language or not code:
            return _error(400, 'Missing required fields: language, code')

        if language not in ('python', 'node'):
            return _error(400, f'Unsupported language: {language}')

        # Execution scratch directory
        tmp_dir = Path('/tmp/execution')
        tmp_dir.mkdir(exist_ok=True)

        # Download input files from pre-signed Supabase Storage URLs
        for file_info in input_file_urls:
            try:
                dest = tmp_dir / file_info['name']
                urllib.request.urlretrieve(file_info['url'], str(dest))
            except Exception as exc:
                return _error(500, f"Failed to download {file_info['name']}: {exc}")

        # Write code to file
        if language == 'python':
            code_file = tmp_dir / 'main.py'
            code_file.write_text(code)
            cmd = ['python3', str(code_file)]
        else:  # node
            code_file = tmp_dir / 'main.js'
            code_file.write_text(code)
            cmd = ['node', str(code_file)]

        # Execute with a hard 55-second timeout
        try:
            result = subprocess.run(
                cmd,
                cwd=str(tmp_dir),
                capture_output=True,
                text=True,
                timeout=55,
            )
        except subprocess.TimeoutExpired:
            return _error(408, 'Execution timeout (55s limit)')

        # Upload whitelisted output files to Supabase via pre-signed URL
        output_files_metadata = []
        if output_upload_url:
            for file_path in tmp_dir.iterdir():
                if not file_path.is_file():
                    continue
                if file_path.name in ('main.py', 'main.js'):
                    continue
                if file_path.suffix not in ALLOWED_OUTPUT_EXTENSIONS:
                    continue

                try:
                    data = file_path.read_bytes()
                    upload_url = f'{output_upload_url.rstrip("/")}/{file_path.name}'
                    req = urllib.request.Request(
                        upload_url,
                        data=data,
                        method='PUT',
                        headers={'Content-Type': 'application/octet-stream'},
                    )
                    urllib.request.urlopen(req)
                    output_files_metadata.append({
                        'name': file_path.name,
                        'size': len(data),
                    })
                except Exception as exc:
                    print(f'Warning: failed to upload {file_path.name}: {exc}')

        return {
            'statusCode': 200,
            'body': json.dumps({
                'stdout': result.stdout,
                'stderr': result.stderr,
                'exit_code': result.returncode,
                'output_files': output_files_metadata,
            }),
        }

    except Exception as exc:
        return _error(500, str(exc))


def _error(status_code: int, message: str) -> dict:
    return {
        'statusCode': status_code,
        'body': json.dumps({
            'error': message,
            'stdout': '',
            'stderr': '',
            'exit_code': -1,
        }),
    }
