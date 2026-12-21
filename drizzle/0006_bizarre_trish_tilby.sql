CREATE TABLE "daily_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "day_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"date_key" text NOT NULL,
	"template_id" uuid,
	"title" text NOT NULL,
	"fixed" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"done_at" timestamp with time zone,
	"skipped_at" timestamp with time zone,
	"carried_from" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "day_tasks" ADD CONSTRAINT "day_tasks_template_id_daily_tasks_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."daily_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "day_tasks_day_template_uq" ON "day_tasks" USING btree ("date_key","template_id");--> statement-breakpoint
CREATE INDEX "day_tasks_date_idx" ON "day_tasks" USING btree ("date_key");