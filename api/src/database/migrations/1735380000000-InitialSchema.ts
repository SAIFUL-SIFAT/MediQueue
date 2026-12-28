import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1735380000000 implements MigrationInterface {
  name = 'InitialSchema1735380000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

    await queryRunner.query(
      `CREATE TYPE "user_role_enum" AS ENUM('PATIENT', 'RECEPTIONIST', 'DOCTOR')`,
    );
    await queryRunner.query(
      `CREATE TYPE "session_status_enum" AS ENUM('SCHEDULED', 'ACTIVE', 'DELAYED', 'CANCELLED', 'CLOSED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "appointment_status_enum" AS ENUM('BOOKED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED', 'CANCELLED', 'NO_SHOW')`,
    );

    await queryRunner.query(`
      CREATE TABLE "branches" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(120) NOT NULL,
        "address" varchar(255) NOT NULL,
        CONSTRAINT "PK_branches_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(120) NOT NULL,
        "phone" varchar(30) NOT NULL,
        "password_hash" varchar(255) NOT NULL,
        "role" "user_role_enum" NOT NULL,
        "branch_id" uuid,
        CONSTRAINT "UQ_users_phone" UNIQUE ("phone"),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_users_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "doctors" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "specialty" varchar(120) NOT NULL,
        CONSTRAINT "UQ_doctors_user_id" UNIQUE ("user_id"),
        CONSTRAINT "PK_doctors_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_doctors_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "doctor_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "doctor_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "session_date" date NOT NULL,
        "start_time" time NOT NULL,
        "end_time" time NOT NULL,
        "slot_minutes" integer NOT NULL,
        "status" "session_status_enum" NOT NULL DEFAULT 'SCHEDULED',
        "delay_minutes" integer NOT NULL DEFAULT 0,
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "PK_doctor_sessions_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_doctor_sessions_doctor" FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_doctor_sessions_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "appointments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "session_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "slot_time" time NOT NULL,
        "serial" integer NOT NULL,
        "status" "appointment_status_enum" NOT NULL DEFAULT 'BOOKED',
        "idempotency_key" varchar(128),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_appointments_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_appointments_session" FOREIGN KEY ("session_id") REFERENCES "doctor_sessions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_appointments_patient" FOREIGN KEY ("patient_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_appointments_session_slot_active"
      ON "appointments" ("session_id", "slot_time")
      WHERE "status" <> 'CANCELLED'
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_appointments_session_patient_active"
      ON "appointments" ("session_id", "patient_id")
      WHERE "status" <> 'CANCELLED'
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_appointments_session_in_consultation"
      ON "appointments" ("session_id")
      WHERE "status" = 'IN_CONSULTATION'
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_appointments_patient_idempotency"
      ON "appointments" ("patient_id", "idempotency_key")
      WHERE "idempotency_key" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "message" text NOT NULL,
        "read_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notifications_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notifications_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "audit_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "actor_id" uuid NOT NULL,
        "action" varchar(64) NOT NULL,
        "entity" varchar(64) NOT NULL,
        "entity_id" uuid NOT NULL,
        "changes" jsonb NOT NULL,
        "reason" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_logs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_audit_logs_actor" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "audit_logs"`);
    await queryRunner.query(`DROP TABLE "notifications"`);
    await queryRunner.query(
      `DROP INDEX "UQ_appointments_patient_idempotency"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_appointments_session_in_consultation"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_appointments_session_patient_active"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_appointments_session_slot_active"`,
    );
    await queryRunner.query(`DROP TABLE "appointments"`);
    await queryRunner.query(`DROP TABLE "doctor_sessions"`);
    await queryRunner.query(`DROP TABLE "doctors"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TABLE "branches"`);
    await queryRunner.query(`DROP TYPE "appointment_status_enum"`);
    await queryRunner.query(`DROP TYPE "session_status_enum"`);
    await queryRunner.query(`DROP TYPE "user_role_enum"`);
  }
}
