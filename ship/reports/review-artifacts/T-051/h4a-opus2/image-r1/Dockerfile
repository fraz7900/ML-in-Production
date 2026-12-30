# Opus' round 1 plants, unchanged:
# docker build --pull=false --network none --build-arg PLANT=<name> -t yaarian-backend:h4a-rev2-o data/h4a-review2/image-r1
FROM yaarian-backend:t051-h9a
ARG PLANT=none
ENV REVIEW_PLANT=${PLANT}
COPY index.js /app/services/backend/dist/index.js
