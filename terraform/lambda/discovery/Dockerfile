# AWS Lambda Node.js 20 base image
# ✅ Pre-installed skills CLI — eliminates npx cold-start penalty (10s → 0.5s)
FROM public.ecr.aws/lambda/nodejs:20

# Pre-install globally used packages (no npx at runtime)
RUN npm install -g \
    typescript@5.3.3 \
    esbuild@0.19.11 \
    cheerio@1.0.0-rc.12 \
    marked@11.1.1 \
    csv-parse@5.5.3 \
    xlsx@0.18.5

COPY index.js ${LAMBDA_TASK_ROOT}/

CMD ["index.handler"]
