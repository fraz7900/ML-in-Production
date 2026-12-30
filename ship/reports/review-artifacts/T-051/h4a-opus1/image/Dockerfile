# docker build --pull=false --network none --build-arg PLANT=<name> -t yaarian-backend:h4a-rev-o data/h4a-review/image
FROM yaarian-backend:t051-h9a
ARG PLANT=none
ENV REVIEW_PLANT=${PLANT}
COPY index.js /app/services/backend/dist/index.js
