export const plant = (name) => (process.env.PLANT ?? "").split(",").includes(name);
export const nap = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
