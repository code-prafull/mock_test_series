import mongoose from 'mongoose'

const { Schema, model } = mongoose

/**
 * Department structure (PRD 8.5 — must be configurable, not hard-coded).
 *
 * `semesters` and `sections` live on the department rather than in
 * constants, so the HOD can add "Semester 9" or "Section E" without a
 * code change. Exams and students reference these values.
 */
const departmentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 20 },
    description: { type: String, trim: true, maxlength: 500, default: '' },

    /** Enabled semesters, e.g. [1,2,3,4,5,6,7,8] */
    semesters: {
      type: [Number],
      default: [1, 2, 3, 4, 5, 6, 7, 8],
      validate: [(v) => v.every((n) => n >= 1 && n <= 8), 'Semester must be 1-8'],
    },

    /** Enabled sections, e.g. ['A','B'] */
    sections: {
      type: [String],
      default: ['A', 'B'],
      validate: [(v) => v.every((s) => s.length <= 10), 'Section name is too long'],
    },

    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
)

/**
 * Normalise section casing and dedupe semesters on save.
 * Mongoose 9 hooks are promise-based: there is no `next` callback anymore,
 * so a plain synchronous hook that returns nothing is the correct form.
 */
departmentSchema.pre('save', function normalise() {
  this.sections = [...new Set(this.sections.map((s) => String(s).trim().toUpperCase()).filter(Boolean))]
  this.semesters = [...new Set(this.semesters.map(Number))].sort((a, b) => a - b)
})

export const Department = model('Department', departmentSchema)
export default Department
