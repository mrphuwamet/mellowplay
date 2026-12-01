-- A staff-controlled order for prizes within a category: the order they are
-- listed in the CRM and in the exported prize list. It has no effect on the
-- draw itself (that is decided by weight and stock).
ALTER TABLE draw_prizes ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

-- Number the existing prizes 1..n within their category, oldest first.
UPDATE draw_prizes SET sort_order = (
  SELECT COUNT(*) FROM draw_prizes p2
  WHERE p2.category_id = draw_prizes.category_id AND p2.id <= draw_prizes.id
);
