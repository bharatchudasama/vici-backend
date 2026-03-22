"""
VICI Sandbox Lambda — isolated code execution.

Production design decisions:
  - Input files downloaded from pre-signed Supabase URLs (not base64 — avoids 6MB payload limit)
  - Output files returned as base64 in response body (NestJS side uploads to Supabase)
  - Response limit: files totalling up to ~4MB raw (base64 overhead ~33%)
  - No VPC, no NAT Gateway: execution is network-isolated at OS level
  - Timeout: 55s (Lambda hard-limit is 60s; 5s buffer for cleanup)
"""

import json
import subprocess
import urllib.request
import base64
import mimetypes
import os
from pathlib import Path


# Extensions allowed as outputs (security whitelist)
ALLOWED_OUTPUT_EXTENSIONS = {
    '.xlsx', '.csv', '.pdf', '.pptx', '.docx',
    '.md', '.txt', '.json', '.png', '.jpg', '.jpeg',
    '.svg', '.html', '.tsv', '.parquet', '.npy',
}

# Max total bytes of output files to include in response (4MB raw)
MAX_OUTPUT_BYTES = 4 * 1024 * 1024


def _clear_dir(path: Path) -> None:
    """Remove all files in a directory (non-recursive) without removing the dir itself."""
    if path.exists():
        for f in path.iterdir():
            if f.is_file():
                try:
                    f.unlink()
                except Exception:
                    pass


def handler(event, context):
    try:
        language = event.get('language')
        code = event.get('code')
        input_file_urls = event.get('input_file_urls', [])

        if not language or not code:
            return _error(400, 'Missing required fields: language, code')

        if language not in ('python', 'node'):
            return _error(400, f'Unsupported language: {language}')

        # ALWAYS clear output and execution directories at the start of each invocation.
        # Lambda containers are reused (warm starts) so /tmp/ persists between calls.
        # Without this, every execute_code call returns all files from previous runs.
        tmp_dir = Path('/tmp/execution')
        output_dir = Path('/tmp/output')
        input_dir = Path('/tmp/input')

        _clear_dir(tmp_dir)
        _clear_dir(output_dir)
        _clear_dir(input_dir)

        tmp_dir.mkdir(exist_ok=True)
        output_dir.mkdir(exist_ok=True)
        input_dir.mkdir(exist_ok=True)

        # Download input files from pre-signed Supabase Storage URLs into /tmp/input/
        # so user code can access them at /tmp/input/<filename>
        for file_info in input_file_urls:
            try:
                dest = input_dir / file_info['name']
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

        # Collect output files from /tmp/output/ ONLY.
        # /tmp/execution/ contains only the agent's script — don't return it.
        output_files_data = []
        total_bytes = 0
        scan_dirs = [output_dir]

        seen_names = set()
        for scan_dir in scan_dirs:
            if not scan_dir.exists():
                continue
            for file_path in sorted(scan_dir.iterdir()):
                if not file_path.is_file():
                    continue
                if file_path.name in ('main.py', 'main.js'):
                    continue
                if file_path.name in seen_names:
                    continue
                if file_path.suffix.lower() not in ALLOWED_OUTPUT_EXTENSIONS:
                    continue

                file_size = file_path.stat().st_size
                if total_bytes + file_size > MAX_OUTPUT_BYTES:
                    # Too large — include metadata only, no content
                    output_files_data.append({
                        'name': file_path.name,
                        'size': file_size,
                        'content_b64': None,
                        'mime_type': mimetypes.guess_type(file_path.name)[0] or 'application/octet-stream',
                        'too_large': True,
                    })
                    seen_names.add(file_path.name)
                    continue

                try:
                    data = file_path.read_bytes()
                    content_b64 = base64.b64encode(data).decode('utf-8')
                    mime_type = mimetypes.guess_type(file_path.name)[0] or 'application/octet-stream'
                    output_files_data.append({
                        'name': file_path.name,
                        'size': file_size,
                        'content_b64': content_b64,
                        'mime_type': mime_type,
                        'too_large': False,
                    })
                    total_bytes += file_size
                    seen_names.add(file_path.name)
                except Exception as exc:
                    print(f'Warning: could not read {file_path.name}: {exc}')

        return {
            'statusCode': 200,
            'body': json.dumps({
                'stdout': result.stdout,
                'stderr': result.stderr,
                'exit_code': result.returncode,
                'output_files': output_files_data,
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
            'output_files': [],
        }),
    }
