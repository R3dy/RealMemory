// src/errors.ts
var NotImplementedError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "NotImplementedError";
  }
};
var MemoryStoreError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "MemoryStoreError";
  }
};
var MemoryNotFoundError = class extends MemoryStoreError {
  constructor(id) {
    super(`Memory not found: ${id}`);
    this.name = "MemoryNotFoundError";
  }
};
var InvalidTypeError = class extends MemoryStoreError {
  constructor(type) {
    super(`Invalid memory type: ${type}`);
    this.name = "InvalidTypeError";
  }
};
var InvalidConfidenceError = class extends MemoryStoreError {
  constructor(value) {
    super(`Invalid confidence value: ${value}. Must be in [0, 1]`);
    this.name = "InvalidConfidenceError";
  }
};
var DuplicateRelationshipError = class extends MemoryStoreError {
  constructor(sourceId, targetId, type) {
    super(
      `Duplicate relationship: ${sourceId} -> ${targetId} (${type}) already exists`
    );
    this.name = "DuplicateRelationshipError";
  }
};
var SelfRelationshipError = class extends MemoryStoreError {
  constructor(id) {
    super(`Cannot create relationship from a memory to itself: ${id}`);
    this.name = "SelfRelationshipError";
  }
};

// src/project-id.ts
import { createHash } from "crypto";
function deriveProjectId(cwd) {
  return createHash("sha256").update(cwd).digest("hex").slice(0, 16);
}

export {
  NotImplementedError,
  MemoryStoreError,
  MemoryNotFoundError,
  InvalidTypeError,
  InvalidConfidenceError,
  DuplicateRelationshipError,
  SelfRelationshipError,
  deriveProjectId
};
