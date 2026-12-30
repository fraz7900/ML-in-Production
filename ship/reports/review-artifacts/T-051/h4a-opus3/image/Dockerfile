# docker build --pull=false --network none -t yaarian-backend:h4a-rev3-o data/h4a-review3/image
FROM yaarian-backend:t051-h9a
COPY plant.mjs ./plant.mjs
CMD ["node", "--import", "./plant.mjs", "dist/index.js"]
