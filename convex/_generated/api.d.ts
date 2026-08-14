/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminQueries from "../adminQueries.js";
import type * as auth from "../auth.js";
import type * as authAccounts from "../authAccounts.js";
import type * as availability from "../availability.js";
import type * as bookings from "../bookings.js";
import type * as crons from "../crons.js";
import type * as debug from "../debug.js";
import type * as helpers from "../helpers.js";
import type * as http from "../http.js";
import type * as payments from "../payments.js";
import type * as providers from "../providers.js";
import type * as queries from "../queries.js";
import type * as requestBooking from "../requestBooking.js";
import type * as seed from "../seed.js";
import type * as social from "../social.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminQueries: typeof adminQueries;
  auth: typeof auth;
  authAccounts: typeof authAccounts;
  availability: typeof availability;
  bookings: typeof bookings;
  crons: typeof crons;
  debug: typeof debug;
  helpers: typeof helpers;
  http: typeof http;
  payments: typeof payments;
  providers: typeof providers;
  queries: typeof queries;
  requestBooking: typeof requestBooking;
  seed: typeof seed;
  social: typeof social;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
