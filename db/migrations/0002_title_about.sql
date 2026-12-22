CREATE TABLE "seasons" (
	"title_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"name" text NOT NULL,
	"overview" text,
	"air_date" date,
	"poster_url" text,
	"episode_count" integer DEFAULT 0 NOT NULL,
	"episodes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"episodes_read_at" timestamp with time zone,
	CONSTRAINT "seasons_title_id_number_pk" PRIMARY KEY("title_id","number")
);
--> statement-breakpoint
ALTER TABLE "titles" ADD COLUMN "about" jsonb;--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;