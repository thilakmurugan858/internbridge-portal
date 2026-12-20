import mongoose, { Document, Schema } from 'mongoose';

export type ResumeTemplate = 'classic' | 'modern' | 'technical' | 'fresher';

export interface IResume extends Document {
  userId: mongoose.Types.ObjectId;
  template: ResumeTemplate;
  accentColor: string;
  fontFamily: string;
  personalInfo: {
    fullName: string;
    email: string;
    phone: string;
    location: string;
    photoUrl?: string;
  };
  summary: string;
  education: Array<{
    institution: string;
    degree: string;
    department: string;
    startYear: string;
    graduationYear: string;
    score?: string;
  }>;
  technicalSkills: string[];
  softSkills: string[];
  workExperience: Array<{
    company: string;
    designation: string;
    duration: string;
    responsibilities: string;
    achievements?: string;
  }>;
  internships: Array<{
    organization: string;
    role: string;
    duration: string;
    description: string;
  }>;
  projects: Array<{
    title: string;
    description: string;
    technologies: string[];
    link?: string;
  }>;
  certifications: Array<{
    name: string;
    issuer: string;
    date: string;
    credentialUrl?: string;
  }>;
  achievements: string[];
  languages: string[];
  socialLinks: {
    linkedin?: string;
    github?: string;
    portfolio?: string;
    website?: string;
  };
  references?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ResumeSchema = new Schema<IResume>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    template: {
      type: String,
      enum: ['classic', 'modern', 'technical', 'fresher'],
      default: 'classic',
    },
    accentColor: { type: String, default: '#4f46e5' },
    fontFamily: { type: String, default: 'Helvetica' },
    personalInfo: {
      fullName: { type: String, default: '' },
      email: { type: String, default: '' },
      phone: { type: String, default: '' },
      location: { type: String, default: '' },
      photoUrl: { type: String, default: '' },
    },
    summary: { type: String, default: '' },
    education: [
      {
        institution: String,
        degree: String,
        department: String,
        startYear: String,
        graduationYear: String,
        score: String,
      },
    ],
    technicalSkills: [{ type: String }],
    softSkills: [{ type: String }],
    workExperience: [
      {
        company: String,
        designation: String,
        duration: String,
        responsibilities: String,
        achievements: String,
      },
    ],
    internships: [
      {
        organization: String,
        role: String,
        duration: String,
        description: String,
      },
    ],
    projects: [
      {
        title: String,
        description: String,
        technologies: [{ type: String }],
        link: String,
      },
    ],
    certifications: [
      {
        name: String,
        issuer: String,
        date: String,
        credentialUrl: String,
      },
    ],
    achievements: [{ type: String }],
    languages: [{ type: String }],
    socialLinks: {
      linkedin: String,
      github: String,
      portfolio: String,
      website: String,
    },
    references: { type: String, default: '' },
  },
  { timestamps: true }
);

export const Resume = mongoose.model<IResume>('Resume', ResumeSchema);
