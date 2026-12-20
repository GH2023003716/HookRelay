import mongoose from 'mongoose';

const endpointSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2048,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 400,
    },
    enabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    // Cryptographically random secret used to compute HMAC SHA-256 signatures.
    // Excluded from default queries; returned only on creation or explicit rotation.
    signingSecret: {
      type: String,
      required: true,
      select: false,
    },
    signingSecretPreview: {
      type: String,
      required: true,
    },
    secretRotatedAt: {
      type: Date,
      default: Date.now,
    },
    // ["*"] subscribes to all event types created by the user.
    eventTypes: {
      type: [String],
      default: ['*'],
      validate: {
        validator(arr) {
          return Array.isArray(arr) && arr.length > 0 && arr.length <= 25;
        },
        message: 'eventTypes must contain between 1 and 25 entries.',
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        ret.userId = String(ret.userId);
        delete ret._id;
        delete ret.signingSecret;
        return ret;
      },
    },
  }
);

endpointSchema.index({ userId: 1, createdAt: -1 });
endpointSchema.index({ userId: 1, enabled: 1 });

export const Endpoint = mongoose.models.Endpoint || mongoose.model('Endpoint', endpointSchema);
