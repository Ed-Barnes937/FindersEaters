-- The original text never changes (docs/spec/data-model.md section 4.1): a typo
-- is fixed by a correction, because corrections are anchored to the text.
CREATE FUNCTION "recipe_source_is_immutable"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'recipe.source is immutable' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "recipe_source_immutable"
BEFORE UPDATE OF "source" ON "recipe"
FOR EACH ROW EXECUTE FUNCTION "recipe_source_is_immutable"();
