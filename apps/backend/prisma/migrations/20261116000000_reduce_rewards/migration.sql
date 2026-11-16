-- Giảm xu thưởng (điểm danh 1 xu/ngày, ngày 7 nhận 3 xu) + thêm nhiệm vụ ngày để giữ chân người dùng.
ALTER TABLE "settings" ALTER COLUMN "checkinRewards" SET DEFAULT '[1,1,1,1,1,1,3]';
ALTER TABLE "settings" ALTER COLUMN "dailyMissions" SET DEFAULT '[{"key":"read","target":3,"reward":2},{"key":"listen","target":1,"reward":1},{"key":"comment","target":1,"reward":1},{"key":"follow","target":1,"reward":1},{"key":"rate","target":1,"reward":1},{"key":"favorite","target":1,"reward":1},{"key":"art","target":1,"reward":1}]';
ALTER TABLE "settings" ALTER COLUMN "referralRewardReferrer" SET DEFAULT 10;
ALTER TABLE "settings" ALTER COLUMN "referralRewardReferee" SET DEFAULT 5;

UPDATE "settings" SET
  "checkinRewards" = '[1,1,1,1,1,1,3]'::jsonb,
  "dailyMissions" = '[{"key":"read","target":3,"reward":2},{"key":"listen","target":1,"reward":1},{"key":"comment","target":1,"reward":1},{"key":"follow","target":1,"reward":1},{"key":"rate","target":1,"reward":1},{"key":"favorite","target":1,"reward":1},{"key":"art","target":1,"reward":1}]'::jsonb,
  "referralRewardReferrer" = 10,
  "referralRewardReferee" = 5;
