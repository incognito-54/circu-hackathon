FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MARKET_HOST=0.0.0.0 \
    MARKET_REQUIRE_POSTGRES=1 \
    MARKET_SECURE_COOKIE=1

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY market.py learning.py listing_photos.py description_examples.py ./

USER 10001:10001
CMD ["python", "market.py"]
