-- Ids are fixed so tests and the README can refer to them. Every seeded
-- password is the user's name in lower case followed by "-password-1".
INSERT INTO users (id, name, email, role, password_hash, password_salt) VALUES
  (1, 'Mia', 'mia@example.com', 'MEMBER', 'c5f5459ed194afa80d1fb9c1a87986685712723f1b00ea98713660cd915ea279', 'seed-salt-1'),
  (2, 'Noor', 'noor@example.com', 'MEMBER', '8aaea8cb164e5b2af8e042dace047ab6e85b3c0298cc8034dcbe6380b8eeaabe', 'seed-salt-2'),
  (3, 'Oli', 'oli@example.com', 'MEMBER', '83e540cde9cbde2747f0de9548bed07dd624e3166c7aa1e3346df0071093ba43', 'seed-salt-3'),
  (4, 'Pat', 'pat@example.com', 'MODERATOR', 'a9cf30d2974837111fdd73931878de5b105ad011603201bdefbe222b20aa84ed', 'seed-salt-4'),
  (5, 'Quinn', 'quinn@example.com', 'MEMBER', '3f1a5efba176ea1554e616d53327b7923f7091efd1c26e3250986fb27c5c89a9', 'seed-salt-5');
