CREATE TABLE "title_meanings" (
	"title_id" uuid PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"read_as" text NOT NULL,
	"vector" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "title_meanings" ADD CONSTRAINT "title_meanings_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;