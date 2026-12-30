FROM yaarian-backend:t051-h9a
ARG CASE
ENV REVIEW_CASE=$CASE
COPY observe.mjs ./observe.mjs
CMD ["node", "--import", "./observe.mjs", "dist/index.js"]
