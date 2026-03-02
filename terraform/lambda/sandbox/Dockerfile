# AWS Lambda Python 3.12 base image
# ✅ Container image → no 250MB .zip limit (supports torch/transformers)
FROM public.ecr.aws/lambda/python:3.12

# Build tools for native extensions
RUN yum install -y \
    gcc \
    gcc-c++ \
    freetype-devel \
    libpng-devel \
    libjpeg-devel \
    zlib-devel \
    && yum clean all

# Install Python packages
# pip cache disabled to keep image size minimal
RUN pip install --no-cache-dir \
    pandas==2.1.4 \
    numpy==1.26.2 \
    matplotlib==3.8.2 \
    openpyxl==3.1.2 \
    pdfplumber==0.10.3 \
    python-pptx==0.6.23 \
    python-docx==1.1.0 \
    Pillow==10.1.0 \
    pyyaml==6.0.1 \
    beautifulsoup4==4.12.2 \
    jinja2==3.1.2 \
    tabulate==0.9.0 \
    scikit-learn==1.3.2 \
    scipy==1.11.4 \
    seaborn==0.13.0

COPY index.py ${LAMBDA_TASK_ROOT}/

CMD ["index.handler"]
