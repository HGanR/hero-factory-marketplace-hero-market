-- Additive, separate City V2 storage. Apply explicitly to the intended database.
-- Does not modify Green Terrain, existing worlds, placements, users or assets.
CREATE TABLE IF NOT EXISTS troo_city_catalogs (
  scope VARCHAR(80) NOT NULL PRIMARY KEY,
  revision INT NOT NULL,
  catalog JSON NOT NULL,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
