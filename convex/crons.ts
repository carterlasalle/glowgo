import { cronJobs } from "convex/server";
import { api } from "./_generated/api";

const crons = cronJobs();

// expire unaccepted booking requests every minute
crons.interval("expire-requests", { minutes: 1 }, api.bookings.expireRequested);

// balance-retry: hourly, retry balance_pending bookings
crons.interval("retry-balance", { hours: 1 }, api.payments.retryBalancePending);

export default crons;
