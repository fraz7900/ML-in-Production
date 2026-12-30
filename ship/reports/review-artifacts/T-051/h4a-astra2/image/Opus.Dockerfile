FROM yaarian-backend:t051-h9a
ARG PLANT
ENV REVIEW_PLANT=$PLANT
COPY index.js /app/services/backend/dist/index.js
