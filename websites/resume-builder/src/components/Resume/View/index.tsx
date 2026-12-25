import React, { ReactNode } from "react";
import GithubIconSVG from "../../../images/github-mark.inline.svg";
import LinkedinIconSVG from "../../../images/linkedin.inline.svg";
import Image from "next/image";
import { Education, Experience, Project, Resume } from "@/controller/types";
import Markdown from "@discontent/component-library/components/Markdown";
import Link from "next/link";
import {
  descriptionHref,
  emailLink,
  githubLink,
  linkedinLink,
  websiteLink,
  type ResumeLink,
} from "../links";

function GithubIcon() {
  return (
    <Image src={GithubIconSVG} alt="" className="inline-block w-4 h-4 mr-1" />
  );
}

function LinkedinIcon() {
  return (
    <Image src={LinkedinIconSVG} alt="" className="inline-block w-4 mr-1" />
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <div
      data-print="heading"
      className="text-2xl font-bold my-1 py-1 border-b-2 border-black"
    >
      {children}
    </div>
  );
}

/** An address on the resume: a link, or plain words when it can't be one. */
function AddressLink({
  link: { href, label },
  icon,
}: {
  link: ResumeLink;
  icon?: ReactNode;
}) {
  if (!href) return <span>{label}</span>;
  return (
    <Link target="_blank" href={href}>
      {icon}
      <span className="underline">{label}</span>
    </Link>
  );
}

function ContactItem({ children }: { children: ReactNode }) {
  return <span className="m-1 inline-block max-w-full">{children}</span>;
}

const ContactInfo = ({
  address,
  email,
  phone,
  github,
  linkedin,
  website,
}: {
  address?: string;
  email?: string;
  phone?: string;
  github?: string;
  linkedin?: string;
  website?: string;
}) => {
  return (
    <div className="items-center justify-center mt-1 text-center">
      {address && <div className="m-1">{address}</div>}
      {email && (
        <ContactItem>
          <AddressLink link={emailLink(email)} />
        </ContactItem>
      )}
      {phone && (
        <ContactItem>
          <AddressLink link={{ href: `tel:${phone.trim()}`, label: phone }} />
        </ContactItem>
      )}
      {website && (
        <ContactItem>
          <AddressLink link={websiteLink(website)} />
        </ContactItem>
      )}
      {github && (
        <ContactItem>
          <AddressLink link={githubLink(github)} icon={<GithubIcon />} />
        </ContactItem>
      )}
      {linkedin && (
        <ContactItem>
          <AddressLink link={linkedinLink(linkedin)} icon={<LinkedinIcon />} />
        </ContactItem>
      )}
    </div>
  );
};

/** "2019 - 2021", or the one date that was given. */
const Dates = ({
  startDate,
  endDate,
}: {
  startDate?: string | null;
  endDate?: string | null;
}) => {
  const dates = [startDate, endDate].filter((date) => date?.trim());
  return dates.length > 0 ? <div>{dates.join(" - ")}</div> : null;
};

/** A description's links get the same care as the ones in the contact line. */
function DescriptionLink({
  href,
  children,
}: {
  href?: string;
  children?: ReactNode;
}) {
  const address = href && descriptionHref(href);
  if (!address) return <>{children}</>;
  return (
    <Link href={address} target="_blank">
      {children}
    </Link>
  );
}

function Description({ children }: { children: string }) {
  return (
    <Markdown
      forceWrapper={true}
      components={{ a: { component: DescriptionLink } }}
    >
      {children}
    </Markdown>
  );
}

const EducationList = ({ education }: { education?: Education[] }) => {
  return education && education.length > 0 ? (
    <div className="mt-4">
      <SectionHeading>Education</SectionHeading>
      <ul>
        {education.map(({ achievement, school, startDate, endDate }, i) => (
          <li key={i} data-print="entry" className="my-1">
            {achievement && <div className="font-bold">{achievement}</div>}
            {school && <div>{school}</div>}
            <Dates startDate={startDate} endDate={endDate} />
          </li>
        ))}
      </ul>
    </div>
  ) : null;
};

const ExperienceList = ({
  experience,
}: {
  readonly experience?: Experience[];
}) => {
  return experience && experience.length > 0 ? (
    <div className="mt-2">
      <SectionHeading>Experience</SectionHeading>
      <ul>
        {experience.map(
          ({ startDate, endDate, description, title, company }, i) => (
            <li key={i} data-print="entry" className="mt-2 text-sm ml-1">
              <div className="my-1">
                <div className="text-lg font-bold">{title}</div>
                <div className="text-base">{company}</div>
                <Dates startDate={startDate} endDate={endDate} />
              </div>
              {description && <Description>{description}</Description>}
            </li>
          ),
        )}
      </ul>
    </div>
  ) : null;
};

const ProjectLink = ({ url }: { url: string }) => {
  const link = websiteLink(url);
  const repoName = /^https?:\/\/(?:www\.)?github\.com\/(.+?)\/*$/.exec(
    link.href ?? "",
  )?.[1];
  return (
    <span className="mr-2">
      {repoName ? (
        <AddressLink
          link={{ href: link.href, label: repoName }}
          icon={<GithubIcon />}
        />
      ) : (
        <AddressLink link={link} />
      )}
    </span>
  );
};

const ProjectsList = ({ projects }: { readonly projects?: Project[] }) => {
  return projects && projects.length > 0 ? (
    <div>
      <SectionHeading>Projects</SectionHeading>
      <ul className="pl-1">
        {projects.map(({ description, url, name, startDate, endDate }, i) => (
          <li key={i} data-print="entry">
            <div className="my-2">
              <div className="font-bold text-lg">{name}</div>
              <Dates startDate={startDate} endDate={endDate} />
              {url && (
                <div className="text-sm">
                  {url
                    .filter((itemUrl) => itemUrl?.trim())
                    .map((itemUrl, i) => (
                      <ProjectLink url={itemUrl} key={i} />
                    ))}
                </div>
              )}
            </div>
            {description && <Description>{description}</Description>}
          </li>
        ))}
      </ul>
    </div>
  ) : null;
};

const SkillsList = ({ skills }: { skills?: string[] }) => {
  const listed = skills?.filter((skill) => skill?.trim()) ?? [];
  if (listed.length === 0) return null;
  return (
    <div className="mt-4">
      <SectionHeading>Skills</SectionHeading>
      <ul
        data-print="entry"
        className="font-bold text-lg justify-center items-center"
      >
        {listed.map((skill, i) => (
          <li key={i} className="my-1 mx-1 inline-block">
            {skill}
            {i < listed.length - 1 && ", "}
          </li>
        ))}
      </ul>
    </div>
  );
};

export const ResumeView = ({
  resume,
  id,
}: {
  readonly resume?: Resume;
  id?: string;
}) => {
  const {
    job,
    education,
    experience,
    projects,
    skills,
    github,
    address,
    email,
    name,
    phone,
    linkedin,
    website,
  } = resume || {};
  return (
    <div
      id={id}
      className="bg-white text-black w-full h-full p-2 print:p-0 justify-center wrap-break-word"
    >
      <div>
        <div>
          <div className="text-center">
            {name && <div className="text-3xl font-bold">{name}</div>}
            {job && <div className="text-xl my-1">{job}</div>}
          </div>
          <div>
            <ContactInfo
              phone={phone}
              email={email}
              address={address}
              github={github}
              linkedin={linkedin}
              website={website}
            />
          </div>
          <ExperienceList experience={experience} />
          <ProjectsList projects={projects} />
          <EducationList education={education} />
          <SkillsList skills={skills} />
        </div>
      </div>
    </div>
  );
};
