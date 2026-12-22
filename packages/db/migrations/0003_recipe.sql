CREATE TYPE "public"."capture_route" AS ENUM('paste', 'android_share', 'ios_shortcut', 'manual');--> statement-breakpoint
CREATE TYPE "public"."html_origin" AS ENUM('device', 'server');--> statement-breakpoint
CREATE TYPE "public"."provenance_kind" AS ENUM('url', 'book', 'own');--> statement-breakpoint
CREATE TYPE "public"."resolution" AS ENUM('exact', 'parent', 'unresolved');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('complete', 'partial');--> statement-breakpoint
CREATE TYPE "public"."yield_kind" AS ENUM('serves', 'makes');--> statement-breakpoint
CREATE TABLE "recipe" (
	"id" uuid PRIMARY KEY NOT NULL,
	"household_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"source" jsonb NOT NULL,
	"provenance_kind" "provenance_kind" NOT NULL,
	"url" text,
	"site_name" text,
	"book_title" text,
	"book_page" text,
	"image_url" text,
	"output" jsonb,
	"engine_version" text,
	"kb_version" text,
	"run_status" "run_status",
	"ran_at" timestamp with time zone,
	"title" text,
	"title_sort" text,
	"total_minutes" numeric,
	"yield_kind" "yield_kind",
	"servings" numeric,
	"unit_system" text,
	"needs_review" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_capture" (
	"recipe_id" uuid PRIMARY KEY NOT NULL,
	"route" "capture_route" NOT NULL,
	"client" text,
	"requested_url" text,
	"final_url" text,
	"html_origin" "html_origin",
	"http_status" integer,
	"html" "bytea",
	"extractor_version" text NOT NULL,
	"report" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_line" (
	"recipe_id" uuid NOT NULL,
	"line_index" integer NOT NULL,
	"part_index" integer NOT NULL,
	"kind" text,
	"ingredient_id" uuid,
	"resolution" "resolution",
	"optional" boolean DEFAULT false NOT NULL,
	"name_normalised" text,
	CONSTRAINT "recipe_line_recipe_id_line_index_part_index_pk" PRIMARY KEY("recipe_id","line_index","part_index")
);
--> statement-breakpoint
CREATE TABLE "recipe_tag" (
	"recipe_id" uuid NOT NULL,
	"dimension" text NOT NULL,
	"value" text NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "recipe_tag_recipe_id_dimension_value_pk" PRIMARY KEY("recipe_id","dimension","value")
);
--> statement-breakpoint
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_capture" ADD CONSTRAINT "recipe_capture_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "kb"."ingredient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_tag" ADD CONSTRAINT "recipe_tag_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_household_url_idx" ON "recipe" USING btree ("household_id","url");--> statement-breakpoint
CREATE INDEX "recipe_line_ingredient_idx" ON "recipe_line" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "recipe_tag_dimension_value_idx" ON "recipe_tag" USING btree ("dimension","value");