-- Ids are fixed so tests and the README can refer to them.
INSERT INTO users (id, name) VALUES (1, 'Ada'), (2, 'Ben'), (3, 'Cleo'), (4, 'Dev'), (5, 'Eli');

INSERT INTO projects (id, name, owner_id) VALUES (1, 'Website', 1), (2, 'Mobile app', 3);

INSERT INTO project_members (project_id, user_id, role) VALUES
  (1, 1, 'OWNER'),
  (1, 2, 'MEMBER'),
  (1, 3, 'MEMBER'),
  (2, 3, 'OWNER'),
  (2, 4, 'MEMBER');
