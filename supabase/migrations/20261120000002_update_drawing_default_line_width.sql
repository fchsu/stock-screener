-- 將 K 線畫線樣式預設線條寬度調整為 3px
ALTER TABLE chart_drawings
  ALTER COLUMN style
  SET DEFAULT '{"color":"#3b82f6","lineWidth":3,"lineStyle":"solid"}'::jsonb;
