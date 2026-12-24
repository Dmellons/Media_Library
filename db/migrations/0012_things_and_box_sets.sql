CREATE TABLE "things" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"make" text,
	"model" text,
	"serial" text,
	"year" integer,
	"condition" "copy_condition",
	"purchase_date" date,
	"purchase_price" numeric(10, 2),
	"purchase_location" text,
	"value" numeric(10, 2),
	"lent_to" text,
	"lent_at" date,
	"notes" text,
	"added_by" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "photos" ALTER COLUMN "copy_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "copies" ADD COLUMN "lent_to" text;--> statement-breakpoint
ALTER TABLE "copies" ADD COLUMN "lent_at" date;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "thing_id" uuid;--> statement-breakpoint
ALTER TABLE "things" ADD CONSTRAINT "things_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "things" ADD CONSTRAINT "things_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "things_household_idx" ON "things" USING btree ("household_id");--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_thing_id_things_id_fk" FOREIGN KEY ("thing_id") REFERENCES "public"."things"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copies_box_set_idx" ON "copies" USING btree ("box_set_id");--> statement-breakpoint
CREATE INDEX "photos_thing_idx" ON "photos" USING btree ("thing_id");--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_of_one" CHECK (num_nonnulls("photos"."copy_id", "photos"."thing_id") = 1);