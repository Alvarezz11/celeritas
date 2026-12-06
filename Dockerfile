FROM python:3.12-slim
# Solo NumPy. Versión fija para que siempre se construya igual.
RUN pip install --no-cache-dir numpy==2.1.3
WORKDIR /app
# El código es de root y solo se puede leer; el programa corre como un usuario normal (1000)
# que solo puede escribir en /app/datos (el volumen).
COPY cerebro.py fisica.py servidor.py ./
COPY web ./web
RUN mkdir -p /app/datos && chown 1000:1000 /app/datos && chmod -R a+rX /app
USER 1000:1000
ENV OPENBLAS_NUM_THREADS=1 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --retries=3 \
  CMD python3 -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/estado', timeout=4)"
CMD ["python3", "servidor.py", "8000"]
