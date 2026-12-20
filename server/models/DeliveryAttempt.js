import mongoose from 'mongoose';

const deliveryAttemptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    deliveryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      required: true,
      index: true,
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
    },
    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
    },
    attemptNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    trigger: {
      type: String,
      enum: ['initial', 'retry', 'manual_replay'],
      default: 'initial',
    },
    outcome: {
      type: String,
      enum: ['succeeded', 'retryable_failure', 'permanent_failure'],
      required: true,
    },
    requestUrl: {
      type: String,
      required: true,
      maxlength: 2048,
    },
    requestHeaders: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    signatureHeader: {
      type: String,
      default: null,
    },
    timestampHeader: {
      type: String,
      default: null,
    },
    responseStatus: {
      type: Number,
      default: null,
    },
    responseHeaders: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    responseBodySnippet: {
      type: String,
      default: null,
    },
    responseTruncated: {
      type: Boolean,
      default: false,
    },
    durationMs: {
      type: Number,
      required: true,
      min: 0,
    },
    errorCode: {
      type: String,
      default: null,
      maxlength: 100,
    },
    errorMessage: {
      type: String,
      default: null,
      maxlength: 1000,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        ret.userId = String(ret.userId);
        ret.deliveryId = String(ret.deliveryId);
        ret.eventId = String(ret.eventId);
        ret.endpointId = String(ret.endpointId);
        delete ret._id;
        return ret;
      },
    },
  }
);

deliveryAttemptSchema.index({ deliveryId: 1, attemptNumber: 1 });
deliveryAttemptSchema.index({ userId: 1, createdAt: -1 });

export const DeliveryAttempt =
  mongoose.models.DeliveryAttempt || mongoose.model('DeliveryAttempt', deliveryAttemptSchema);
