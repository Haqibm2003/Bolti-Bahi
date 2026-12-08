# Bolti Bahi speech server: faster-whisper on CPU. The model downloads on first start into /models.
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py .
RUN mkdir /models && chown nobody /models
ENV HF_HOME=/models BOLTI_ENGINE=whisper BOLTI_MODEL=small BOLTI_PORT=8765
VOLUME /models
EXPOSE 8765
USER nobody
CMD ["python", "server.py"]
