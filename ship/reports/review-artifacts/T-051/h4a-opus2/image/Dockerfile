# docker build --pull=false --network none --build-arg CASE=<name> -t yaarian-backend:h4a-rev2-o data/h4a-review2/image
FROM yaarian-backend:t051-h9a
COPY plant.mjs ./plant.mjs
ARG CASE=none
ENV REVIEW_CASE=${CASE}
CMD ["node", "--import", "./plant.mjs", "dist/index.js"]
