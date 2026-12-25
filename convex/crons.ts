import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("prune live jobs", { hours: 1 }, internal.jobs.prune, {});
export default crons;
