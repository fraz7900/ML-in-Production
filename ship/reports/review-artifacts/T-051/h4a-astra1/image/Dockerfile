FROM yaarian-backend:t051-h9a
COPY observe.mjs ./observe.mjs
ARG CASE
ENV REVIEW_CASE=$CASE
CMD ["node", "--import", "./observe.mjs", "dist/index.js"]
