CREATE TABLE "run_count" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"runs" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "run_count" ADD CONSTRAINT "run_count_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;