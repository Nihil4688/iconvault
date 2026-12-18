// A Community category: one of the fixed shelves that Sync Community libraries are filed under, such as "Product icons" or "Brand & logos". Only admins make, rename, arrange and delete them; every library shared with Sync Community must be in one. Kept apart from personal groups (ProjectGroup), which stay private to their owner.
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const communityCategorySchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 50,
    },
    // The name in lower case, so two categories cannot differ only in case.
    nameKey: {
      type: String,
      required: true,
      lowercase: true,
    },
    // Where admins put it (0 first).
    position: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: "communityCategories",
  },
);

communityCategorySchema.index({ nameKey: 1 }, { unique: true });

export type CommunityCategoryDoc = InferSchemaType<typeof communityCategorySchema>;
export type CommunityCategoryModel = Model<CommunityCategoryDoc>;

const CommunityCategory: CommunityCategoryModel =
  (mongoose.models.CommunityCategory as CommunityCategoryModel | undefined) ??
  mongoose.model<CommunityCategoryDoc>("CommunityCategory", communityCategorySchema);

export default CommunityCategory;
