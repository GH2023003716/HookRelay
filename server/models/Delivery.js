import mongoose from 'mongoose';

export const DELIVERY_STATUSES = ['pending', 'processing', 'retrying', 'succeeded', 'failed'];

const deliverySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },
    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
      index: true,
    },
    endpointUrlSnapshot: {
      type: String,
      required: true,
      maxlength: 2048,
    },
    eventTypeSnapshot: {
      type: String,
      required: true,
      maxlength: 120,
    },
    status: {
      type: String,
      enum: DELIVERY_STATUSES,
      default: 'pending',
      index: true,
    },
    attemptCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
      min: 1,
      max: 10,
    },
    nextAttemptTrigger: {
      type: String,
      enum: ['initial', 'retry', 'manual_replay'],
      default: 'initial',
    },
    nextAttemptAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    leaseOwner: {
      type: String,
      default: null,
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    lastHttpStatus: {
      type: Number,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
      maxlength: 1000,
    },
    lastDurationMs: {
      type: Number,
      default: null,
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    manualReplayCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        ret.userId = String(ret.userId);
        ret.eventId = String(ret.eventId);
        ret.endpointId = String(ret.endpointId);
        delete ret._id;
        return ret;
      },
    },
  }
);

// Worker claiming index: efficiently find due pending/retrying jobs or expired processing leases
deliverySchema.index({ status: 1, nextAttemptAt: 1 });
deliverySchema.index({ status: 1, leaseExpiresAt: 1 });
deliverySchema.index({ userId: 1, createdAt: -1 });
deliverySchema.index({ userId: 1, status: 1, createdAt: -1 });

export const Delivery = mongoose.models.Delivery || mongoose.model('Delivery', deliverySchema);
