// src/project-id.ts
import { createHash } from "crypto";
function deriveProjectId(cwd) {
  return createHash("sha256").update(cwd).digest("hex").slice(0, 16);
}

export {
  deriveProjectId
};
