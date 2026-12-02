import { z } from 'zod';

/**
 * Version of the on-disk/IPC document format for campaigns and scenes.
 * Bump it together with a migration in `migrations.ts`.
 */
export const SCHEMA_VERSION = 1;

/** Stable identifier (UUID or any non-empty string up to 128 chars). */
export const IdSchema = z.string().min(1).max(128);
export type Id = z.infer<typeof IdSchema>;

/** A point or vector on the table plane, in millimetres (ADR-0004). */
export const Vec2Schema = z.strictObject({ x: z.number(), y: z.number() });
export type Vec2 = z.infer<typeof Vec2Schema>;

/** A length in millimetres that must be greater than zero. */
export const PositiveMmSchema = z.number().positive();

/** Opacity from 0 (transparent) to 1 (opaque). */
export const OpacitySchema = z.number().min(0).max(1);

/** CSS-style colour `#rrggbb`. */
export const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'expected a colour like #1a2b3c');
export type Color = z.infer<typeof ColorSchema>;

/** Human-readable name shown in the DM UI. */
export const NameSchema = z.string().trim().min(1).max(200);
