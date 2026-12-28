export const plant = (name: string): boolean => (process.env.PLANT ?? "").split(",").includes(name);
export const nap = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
