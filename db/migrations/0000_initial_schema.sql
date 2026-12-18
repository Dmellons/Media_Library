CREATE TYPE "public"."availability_change" AS ENUM('added', 'removed');--> statement-breakpoint
CREATE TYPE "public"."availability_type" AS ENUM('stream', 'free', 'ads', 'rent', 'buy', 'included');--> statement-breakpoint
CREATE TYPE "public"."copy_condition" AS ENUM('new', 'mint', 'excellent', 'good', 'fair', 'poor');--> statement-breakpoint
CREATE TYPE "public"."copy_format" AS ENUM('bluray_4k', 'bluray', 'dvd', 'game_disc', 'game_cartridge', 'board_game', 'steam', 'xbox', 'playstation', 'switch', 'epic', 'gog', 'digital_other');--> statement-breakpoint
CREATE TYPE "public"."copy_medium" AS ENUM('physical', 'digital');--> statement-breakpoint
CREATE TYPE "public"."entry_status" AS ENUM('queued', 'in_progress', 'paused', 'finished', 'dropped');--> statement-breakpoint
CREATE TYPE "public"."friendship_status" AS ENUM('pending', 'accepted');--> statement-breakpoint
CREATE TYPE "public"."provider_source" AS ENUM('tmdb', 'xbox', 'playstation');--> statement-breakpoint
CREATE TYPE "public"."rating_visibility" AS ENUM('private', 'friends');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('open', 'fulfilled', 'declined');--> statement-breakpoint
CREATE TYPE "public"."suggestion_feedback" AS ENUM('none', 'added', 'seen_it', 'not_interested', 'more_like_this');--> statement-breakpoint
CREATE TYPE "public"."title_kind" AS ENUM('movie', 'tv', 'video_game', 'board_game');--> statement-breakpoint
CREATE TYPE "public"."title_source" AS ENUM('tmdb', 'igdb', 'bgg');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'member');--> statement-breakpoint
CREATE TABLE "availability" (
	"title_id" uuid NOT NULL,
	"region" text NOT NULL,
	"provider_id" uuid NOT NULL,
	"type" "availability_type" NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_title_id_region_provider_id_type_pk" PRIMARY KEY("title_id","region","provider_id","type")
);
--> statement-breakpoint
CREATE TABLE "availability_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title_id" uuid NOT NULL,
	"region" text NOT NULL,
	"provider_id" uuid NOT NULL,
	"type" "availability_type" NOT NULL,
	"change" "availability_change" NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "barcode_titles" (
	"code" text NOT NULL,
	"title_id" uuid NOT NULL,
	CONSTRAINT "barcode_titles_code_title_id_pk" PRIMARY KEY("code","title_id")
);
--> statement-breakpoint
CREATE TABLE "barcodes" (
	"code" text PRIMARY KEY NOT NULL,
	"raw_title" text,
	"format" "copy_format",
	"confirmed_by_count" integer DEFAULT 0 NOT NULL,
	"looked_up_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "copies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"title_id" uuid,
	"medium" "copy_medium" NOT NULL,
	"format" "copy_format" NOT NULL,
	"label" text,
	"edition" text,
	"region_code" text,
	"condition" "copy_condition",
	"disc_count" integer,
	"barcode" text,
	"box_set_id" uuid,
	"purchase_date" date,
	"purchase_price" numeric(8, 2),
	"purchase_location" text,
	"notes" text,
	"added_by" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"status" "entry_status",
	"rating" integer,
	"rating_visibility" "rating_visibility" DEFAULT 'private' NOT NULL,
	"review" text,
	"notes" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"season" integer,
	"episode" integer,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"times_finished" integer DEFAULT 0 NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "friendships" (
	"user_id" uuid NOT NULL,
	"friend_id" uuid NOT NULL,
	"status" "friendship_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "friendships_user_id_friend_id_pk" PRIMARY KEY("user_id","friend_id")
);
--> statement-breakpoint
CREATE TABLE "household_services" (
	"household_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_services_household_id_provider_id_pk" PRIMARY KEY("household_id","provider_id")
);
--> statement-breakpoint
CREATE TABLE "households" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"region" text DEFAULT 'US' NOT NULL,
	"has_plex" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"played_at" timestamp with time zone DEFAULT now() NOT NULL,
	"duration_minutes" integer,
	"players" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"logged_by" uuid
);
--> statement-breakpoint
CREATE TABLE "plex_items" (
	"household_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"added_at" timestamp with time zone,
	CONSTRAINT "plex_items_household_id_title_id_pk" PRIMARY KEY("household_id","title_id")
);
--> statement-breakpoint
CREATE TABLE "providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "provider_source" NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"logo_url" text
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"status" "request_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"prompt" text,
	"reason" text,
	"feedback" "suggestion_feedback" DEFAULT 'none' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"feedback_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "titles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "title_kind" NOT NULL,
	"source" "title_source" NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"year" integer,
	"release_date" date,
	"overview" text,
	"poster_url" text,
	"backdrop_url" text,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"runtime_minutes" integer,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"refreshed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"google_id" text,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"avatar_url" text,
	"role" "user_role" DEFAULT 'member' NOT NULL,
	"can_request_plex" boolean DEFAULT false NOT NULL,
	"steam_id" text,
	"legacy_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_events" ADD CONSTRAINT "availability_events_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_events" ADD CONSTRAINT "availability_events_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barcode_titles" ADD CONSTRAINT "barcode_titles_code_barcodes_code_fk" FOREIGN KEY ("code") REFERENCES "public"."barcodes"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barcode_titles" ADD CONSTRAINT "barcode_titles_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copies" ADD CONSTRAINT "copies_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copies" ADD CONSTRAINT "copies_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copies" ADD CONSTRAINT "copies_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_friend_id_users_id_fk" FOREIGN KEY ("friend_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_services" ADD CONSTRAINT "household_services_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_services" ADD CONSTRAINT "household_services_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_logged_by_users_id_fk" FOREIGN KEY ("logged_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plex_items" ADD CONSTRAINT "plex_items_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plex_items" ADD CONSTRAINT "plex_items_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_provider_idx" ON "availability" USING btree ("provider_id","region");--> statement-breakpoint
CREATE INDEX "availability_events_at_idx" ON "availability_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "copies_household_idx" ON "copies" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "copies_title_idx" ON "copies" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "copies_barcode_idx" ON "copies" USING btree ("barcode");--> statement-breakpoint
CREATE UNIQUE INDEX "entries_user_title_unique" ON "entries" USING btree ("user_id","title_id");--> statement-breakpoint
CREATE INDEX "entries_user_status_idx" ON "entries" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "entries_title_idx" ON "entries" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "plays_household_title_idx" ON "plays" USING btree ("household_id","title_id");--> statement-breakpoint
CREATE UNIQUE INDEX "providers_source_unique" ON "providers" USING btree ("source","source_id");--> statement-breakpoint
CREATE INDEX "requests_status_idx" ON "requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "suggestions_user_idx" ON "suggestions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "titles_source_unique" ON "titles" USING btree ("source","kind","source_id");--> statement-breakpoint
CREATE INDEX "titles_name_idx" ON "titles" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "users_google_id_unique" ON "users" USING btree ("google_id");--> statement-breakpoint
CREATE INDEX "users_household_idx" ON "users" USING btree ("household_id");