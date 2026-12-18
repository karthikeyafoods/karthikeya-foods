ALTER TABLE "staff_users" ADD COLUMN "counter_id" uuid;
--> statement-breakpoint
-- Append a draft only for untouched seed records. No published copy or historical sale changes.
INSERT INTO product_revisions (product_id, revision, name, aliases, description, ingredients, allergens, storage,
  pack_text, name_te, description_te, ingredients_te, veg_type, nutrition, usage, usage_te,
  shelf_life_days, manufacturing, images, label_images)
SELECT r.product_id, 2,
  CASE p.slug WHEN 'coconut-karam' THEN 'Coconut Putnalu Podi' ELSE 'Usiri Karam Podi' END,
  array_append(r.aliases, r.name), r.description, r.ingredients, r.allergens, r.storage,
  r.pack_text, r.name_te, r.description_te, r.ingredients_te, r.veg_type, r.nutrition,
  r.usage, r.usage_te, r.shelf_life_days, r.manufacturing, r.images, r.label_images
FROM products p JOIN product_revisions r ON p.id = r.product_id
WHERE p.publish_state = 'draft' AND p.published_revision IS NULL AND r.revision = 1 AND r.created_by IS NULL
  AND ((p.slug = 'coconut-karam' AND r.name = 'Coconut Karam') OR (p.slug = 'usiri-podi' AND r.name = 'Usiri Podi'))
  AND NOT EXISTS (SELECT 1 FROM product_revisions newer WHERE newer.product_id = p.id AND newer.revision > 1);
