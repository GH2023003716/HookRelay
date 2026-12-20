import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    payloadBytes: {
      type: Number,
      required: true,
      min: 2,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
    },
    source: {
      type: String,
      default: 'api',
      trim: true,
      maxlength: 60,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        ret.userId = String(ret.userId);
        delete ret._id;
        return ret;
      },
    },
  }
);

eventSchema.index({ userId: 1, createdAt: -1 });
eventSchema.index({ userId: 1, type: 1, createdAt: -1 });
eventSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const Event = mongoose.models.Event || mongoose.model('Event', eventSchema);
