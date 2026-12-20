import { IResume } from '../models/Resume';

export class ResumePdfService {
  /**
   * Generates an ATS-friendly, single-column PDF Buffer for the given resume.
   */
  static generateResumePDFBuffer(resume: IResume): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const PDFDocument = require('pdfkit');
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks: Buffer[] = [];

      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const accent = resume.accentColor || '#4f46e5';
      const p = resume.personalInfo || ({} as any);

      // Header
      doc.fontSize(20).fillColor(accent).text(p.fullName || 'InternBridge Candidate', { align: 'left' });
      const contactParts = [p.email, p.phone, p.location].filter(Boolean);
      if (contactParts.length > 0) {
        doc.fontSize(10).fillColor('#475569').text(contactParts.join('  |  '));
      }

      const links = resume.socialLinks || {};
      const linkParts = [links.linkedin, links.github, links.portfolio, links.website].filter(Boolean);
      if (linkParts.length > 0) {
        doc.fontSize(9).fillColor('#2563eb').text(linkParts.join('  |  '));
      }

      doc.moveDown(0.6);
      doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor(accent).lineWidth(1.2).stroke();
      doc.moveDown(0.8);

      const addSectionHeading = (title: string) => {
        doc.moveDown(0.5);
        doc.fontSize(12).fillColor(accent).text(title.toUpperCase());
        doc.moveTo(48, doc.y + 2).lineTo(547, doc.y + 2).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
        doc.moveDown(0.4);
      };

      // Summary
      if (resume.summary) {
        addSectionHeading('Professional Summary');
        doc.fontSize(10).fillColor('#1e293b').text(resume.summary, { align: 'left' });
      }

      // Education
      if (resume.education && resume.education.length > 0) {
        addSectionHeading('Education');
        for (const edu of resume.education) {
          doc
            .fontSize(10.5)
            .fillColor('#0f172a')
            .text(`${edu.degree || ''} ${edu.department ? `in ${edu.department}` : ''} — ${edu.institution || ''}`);
          doc
            .fontSize(9.5)
            .fillColor('#475569')
            .text(`${edu.startYear || ''} - ${edu.graduationYear || ''}${edu.score ? `  |  Score: ${edu.score}` : ''}`);
          doc.moveDown(0.3);
        }
      }

      // Skills
      const allSkills = [...(resume.technicalSkills || []), ...(resume.softSkills || [])].filter(Boolean);
      if (allSkills.length > 0) {
        addSectionHeading('Skills');
        if (resume.technicalSkills?.length) {
          doc.fontSize(10).fillColor('#1e293b').text(`Technical: ${resume.technicalSkills.join(', ')}`);
        }
        if (resume.softSkills?.length) {
          doc.fontSize(10).fillColor('#1e293b').text(`Soft Skills: ${resume.softSkills.join(', ')}`);
        }
      }

      // Work Experience
      if (resume.workExperience && resume.workExperience.length > 0) {
        addSectionHeading('Work Experience');
        for (const exp of resume.workExperience) {
          doc.fontSize(10.5).fillColor('#0f172a').text(`${exp.designation || ''} — ${exp.company || ''}`);
          doc.fontSize(9.5).fillColor('#64748b').text(exp.duration || '');
          if (exp.responsibilities) doc.fontSize(9.5).fillColor('#334155').text(exp.responsibilities);
          if (exp.achievements) doc.fontSize(9.5).fillColor('#334155').text(`Achievements: ${exp.achievements}`);
          doc.moveDown(0.3);
        }
      }

      // Internships
      if (resume.internships && resume.internships.length > 0) {
        addSectionHeading('Internship Experience');
        for (const intern of resume.internships) {
          doc.fontSize(10.5).fillColor('#0f172a').text(`${intern.role || ''} — ${intern.organization || ''}`);
          doc.fontSize(9.5).fillColor('#64748b').text(intern.duration || '');
          if (intern.description) doc.fontSize(9.5).fillColor('#334155').text(intern.description);
          doc.moveDown(0.3);
        }
      }

      // Projects
      if (resume.projects && resume.projects.length > 0) {
        addSectionHeading('Projects');
        for (const proj of resume.projects) {
          doc.fontSize(10.5).fillColor('#0f172a').text(proj.title || '');
          if (proj.technologies?.length) {
            doc.fontSize(9).fillColor('#475569').text(`Tech: ${proj.technologies.join(', ')}`);
          }
          if (proj.description) doc.fontSize(9.5).fillColor('#334155').text(proj.description);
          if (proj.link) doc.fontSize(9).fillColor('#2563eb').text(proj.link);
          doc.moveDown(0.3);
        }
      }

      // Certifications
      if (resume.certifications && resume.certifications.length > 0) {
        addSectionHeading('Certifications');
        for (const cert of resume.certifications) {
          doc
            .fontSize(10)
            .fillColor('#1e293b')
            .text(`${cert.name || ''} — ${cert.issuer || ''} (${cert.date || ''})`);
        }
      }

      // Achievements & Languages
      if (resume.achievements && resume.achievements.length > 0) {
        addSectionHeading('Achievements & Awards');
        for (const ach of resume.achievements) {
          doc.fontSize(9.5).fillColor('#334155').text(`• ${ach}`);
        }
      }

      if (resume.languages && resume.languages.length > 0) {
        addSectionHeading('Languages');
        doc.fontSize(10).fillColor('#1e293b').text(resume.languages.join(', '));
      }

      doc.end();
    });
  }
}
