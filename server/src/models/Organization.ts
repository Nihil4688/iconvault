// An organization people sign in from: a Microsoft Entra tenant or a Google Workspace domain. Created the first time someone from it signs in; membership is stored on the user (User.organizationId) and refreshed at every sign-in.
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const organizationSchema = new Schema(
  {
    provider: { type: String, required: true, enum: ["google", "microsoft"] },
    // Microsoft: the tenant id (tid). Google: the Workspace domain (hd).
    externalId: { type: String, required: true, trim: true, lowercase: true },
    // What people see, for example "example.com".
    name: { type: String, required: true, trim: true, maxlength: 200 },
  },
  {
    timestamps: true,
    collection: "organizations",
  },
);

organizationSchema.index({ provider: 1, externalId: 1 }, { unique: true });

export type OrganizationDoc = InferSchemaType<typeof organizationSchema>;
export type OrganizationModel = Model<OrganizationDoc>;

const Organization: OrganizationModel =
  (mongoose.models.Organization as OrganizationModel | undefined) ??
  mongoose.model<OrganizationDoc>("Organization", organizationSchema);

export default Organization;
