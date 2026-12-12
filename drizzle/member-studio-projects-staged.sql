CREATE TABLE IF NOT EXISTS member_studio_projects (
 id CHAR(36) NOT NULL,
 user_id INT NOT NULL,
 product_key VARCHAR(100) NOT NULL,
 title VARCHAR(160) NOT NULL,
 kind VARCHAR(16) NOT NULL,
 project_json MEDIUMTEXT NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY (user_id, product_key, id),
 KEY member_studio_updated (user_id, product_key, updated_at)
);
