import {FAULTS as b1} from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3d-opus-r1/faults-b1.mjs";
import {FAULTS as k3} from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3d-opus-r1/faults-k3d.mjs";
export const FAULTS=Object.fromEntries(["limit-not-for-null","limit-by-the-minute","bio-with-a-call","unknown-prompt-throws","opener-language-lost"].map(n=>[n,b1[n]]));
FAULTS["end-before-log"]={...k3["end-before-log"],tests:["decide","lift-and-end","k3d2-points","k3f-repro","k3g-closings"].map(x=>"src/staff/"+x+".test.ts")};
