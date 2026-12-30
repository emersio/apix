import { adjustments } from "./adjustments";
import { filters, lensBlur } from "./filters";
import type { Op } from "./types";

export { adjustments, filters };

export const opsById = new Map<string, Op>([...adjustments, ...filters, lensBlur].map((o) => [o.id, o]));
