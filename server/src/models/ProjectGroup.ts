import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const projectGroupSchema = new Schema(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 50,
    },
    nameKey: {
      type: String,
      required: true,
      lowercase: true,
    },
    // Where the owner put it when they arranged their groups (0 first). Null until then: those come first, newest first, as before.
    position: {
      type: Number,
      default: null,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: "projectGroups",
  },
);

projectGroupSchema.index({ ownerId: 1, nameKey: 1 }, { unique: true });

export type ProjectGroupDoc = InferSchemaType<typeof projectGroupSchema>;
export type ProjectGroupModel = Model<ProjectGroupDoc>;

const ProjectGroup: ProjectGroupModel =
  (mongoose.models.ProjectGroup as ProjectGroupModel | undefined) ??
  mongoose.model<ProjectGroupDoc>("ProjectGroup", projectGroupSchema);

export default ProjectGroup;
