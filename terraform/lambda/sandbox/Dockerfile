# AWS Lambda Python 3.12 base image
# ✅ Container image → no 250MB .zip limit (supports torch/transformers)
FROM public.ecr.aws/lambda/python:3.12

# Build tools for native extensions (Python 3.12 image uses dnf, not yum)
RUN dnf install -y \
    gcc \
    gcc-c++ \
    freetype-devel \
    libpng-devel \
    libjpeg-devel \
    zlib-devel \
    && dnf clean all

# ── Core data science stack ───────────────────────────────────────────────────
RUN pip install --no-cache-dir \
    pandas==2.1.4 \
    numpy==1.26.2 \
    scipy==1.11.4 \
    scikit-learn==1.3.2 \
    statsmodels==0.14.1

# ── Visualisation ─────────────────────────────────────────────────────────────
# kaleido: renders plotly figures to static PNG/SVG without a browser
RUN pip install --no-cache-dir \
    matplotlib==3.8.2 \
    seaborn==0.13.0 \
    plotly==5.18.0 \
    kaleido==0.2.1

# ── File I/O (Excel, PDF, Word, PowerPoint, Parquet, YAML, JSON) ──────────────
RUN pip install --no-cache-dir \
    openpyxl==3.1.2 \
    xlrd==2.0.1 \
    pdfplumber==0.10.3 \
    python-pptx==0.6.23 \
    python-docx==1.1.0 \
    pyarrow==14.0.2 \
    pyyaml==6.0.1

# ── Web, templating, NLP, utilities ───────────────────────────────────────────
RUN pip install --no-cache-dir \
    requests==2.31.0 \
    beautifulsoup4==4.12.2 \
    Pillow==10.1.0 \
    jinja2==3.1.2 \
    tabulate==0.9.0 \
    nltk==3.8.1 \
    sqlalchemy==2.0.23

COPY index.py ${LAMBDA_TASK_ROOT}/

CMD ["index.handler"]
