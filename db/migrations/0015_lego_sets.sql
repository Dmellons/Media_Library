CREATE TABLE "lego_sets" (
	"set_num" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"year" integer,
	"theme" text,
	"pieces" integer DEFAULT 0 NOT NULL,
	"image_url" text,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "things" ADD COLUMN "lego_set_num" text;--> statement-breakpoint
ALTER TABLE "things" ADD CONSTRAINT "things_lego_set_num_lego_sets_set_num_fk" FOREIGN KEY ("lego_set_num") REFERENCES "public"."lego_sets"("set_num") ON DELETE no action ON UPDATE no action;