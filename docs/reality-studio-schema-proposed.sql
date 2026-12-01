-- PROPOSED: review against application persistence and authorization before execution.
CREATE TABLE IF NOT EXISTS reality_showcase_revisions (
  id VARCHAR(36) NOT NULL,
  configuration JSON NOT NULL,
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS reality_showcase_state (
  id VARCHAR(32) NOT NULL,
  draft_revision_id VARCHAR(36) DEFAULT NULL,
  published_revision_id VARCHAR(36) DEFAULT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);
-- Application must validate slot identifiers, approved storage references,
-- media types, enabled flags and ordering before inserting revisions.
-- Publish and restore must require verified admin authorization and atomically
-- update the published pointer. Never expose drafts through the public API.
-- No existing tables are altered.
