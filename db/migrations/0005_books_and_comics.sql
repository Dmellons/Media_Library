ALTER TYPE "public"."copy_format" ADD VALUE 'hardcover';--> statement-breakpoint
ALTER TYPE "public"."copy_format" ADD VALUE 'paperback';--> statement-breakpoint
ALTER TYPE "public"."copy_format" ADD VALUE 'ebook';--> statement-breakpoint
ALTER TYPE "public"."copy_format" ADD VALUE 'audiobook';--> statement-breakpoint
ALTER TYPE "public"."copy_format" ADD VALUE 'comic_issue';--> statement-breakpoint
ALTER TYPE "public"."copy_format" ADD VALUE 'graphic_novel';--> statement-breakpoint
ALTER TYPE "public"."title_kind" ADD VALUE 'book';--> statement-breakpoint
ALTER TYPE "public"."title_kind" ADD VALUE 'comic';--> statement-breakpoint
ALTER TYPE "public"."title_source" ADD VALUE 'openlibrary';--> statement-breakpoint
ALTER TYPE "public"."title_source" ADD VALUE 'metron';