import { describe, it, expect } from "vitest";
import { splitResumeSections } from "../src/mcp/tools/resumes/tailorResume.js";

describe("splitResumeSections", () => {
  it("should split multiline markdown headings into sections", () => {
    const resume = `Jane Doe
jane@example.com

## Summary
Experienced engineer with 5 years of experience.

## Skills
TypeScript, Node.js

## Experience
Company A - Senior Engineer

## Education
University of X
`;

    const sections = splitResumeSections(resume);
    expect(sections.summary).toBe("Experienced engineer with 5 years of experience.");
    expect(sections.skills).toBe("TypeScript, Node.js");
    expect(sections.experience).toBe("Company A - Senior Engineer");
    expect(sections.education).toBe("University of X");
    expect(sections.header).toBe("Jane Doe\njane@example.com");
  });

  it("should split plain uppercase headings into sections", () => {
    const resume = `John Smith

SUMMARY
Senior developer.

SKILLS
Go, React

EXPERIENCE
Acme - Engineer

PROJECTS
Pet project
`;

    const sections = splitResumeSections(resume);
    expect(sections.summary).toBe("Senior developer.");
    expect(sections.skills).toBe("Go, React");
    expect(sections.experience).toBe("Acme - Engineer");
    expect(sections.projects).toBe("Pet project");
  });

  it("should not treat body text mentioning a section word as a heading", () => {
    const resume = `SUMMARY
I have professional experience building applications.
I also enjoy side projects.

EXPERIENCE
Led a team of engineers.
`;

    const sections = splitResumeSections(resume);
    expect(sections.summary).toBe(
      "I have professional experience building applications.\nI also enjoy side projects."
    );
    expect(sections.experience).toBe("Led a team of engineers.");
  });

  it("should support markdown heading levels with colons", () => {
    const resume = `### Professional Summary:
Architect.

### Technical Skills:
AWS, Terraform

### Work Experience:
Built infrastructure.
`;

    const sections = splitResumeSections(resume);
    expect(sections.summary).toBe("Architect.");
    expect(sections.skills).toBe("AWS, Terraform");
    expect(sections.experience).toBe("Built infrastructure.");
  });
});
