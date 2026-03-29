ALTER TABLE "projects" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_type" text DEFAULT 'blank' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "phase" text DEFAULT 'setup' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "build_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "preview_url" text;--> statement-breakpoint
CREATE INDEX "idx_projects_phase" ON "projects" USING btree ("phase");--> statement-breakpoint
CREATE INDEX "idx_projects_build_status" ON "projects" USING btree ("build_status");