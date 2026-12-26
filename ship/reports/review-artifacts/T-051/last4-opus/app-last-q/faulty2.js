// Review only: the same transformer, with the second list added to the first.
Object.assign(require("./faults.js"), require("./faults2.js"));
module.exports = require("./faulty.js");
