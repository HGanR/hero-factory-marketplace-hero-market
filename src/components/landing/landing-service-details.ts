/** Visitor-facing education, not a promise of earnings or legal status. */
export type LandingServiceDetail = {
  overview: string;
  audience: string;
  useCases: readonly string[];
  benefit: string;
  market?: { label: string; href: string };
  resource?: { label: string; href: string };
};

export const LANDING_SERVICE_DETAILS: Readonly<Record<string, LandingServiceDetail>> = {
  "Sovereign ID": {
    overview: "A digital identity credential can help you present and verify information about yourself, your organization or your membership.",
    audience: "Individuals, creators and organizations.",
    useCases: ["Membership credentials", "Professional profiles", "Access verification"],
    benefit: "Create a consistent, portable identity experience. A private credential does not replace government-issued identification.",
  },
  "Digital Trust & Smart Trust OS": {
    overview: "A digital trust workspace brings trust documents, asset records and administration into one organized system. Smart Trust OS helps you manage that information.",
    audience: "Trustees, families and business owners.",
    useCases: ["Organize trust records and assets", "Track administrative decisions", "Maintain beneficiary and document records"],
    benefit: "Spend less time searching for records and build a clearer administrative history. A digital record alone does not establish a valid trust.",
  },
  "Business Growth": {
    overview: "Grow your business with AI-assisted marketing, automated customer follow-up and digital real estate. Imagine placing a virtual storefront, office or venue in your 3D world to introduce customers to your products and services.",
    audience: "Entrepreneurs and growing businesses.",
    useCases: ["Engage customers with virtual storefronts and product demos", "Use AI agents for lead capture and follow-up", "Explore paid workshops, memberships and events"],
    benefit: "Reach new audiences and explore additional revenue streams while managing operating costs. Revenue depends on customer demand, execution and expenses; it is not guaranteed.",
  },
  "AI Agent Studio": {
    overview: "An AI agent is a digital assistant that can answer questions and carry out defined tasks using approved tools and workflows.",
    audience: "Business owners, professionals and creators.",
    useCases: ["Customer service and inquiries", "Appointment and lead workflows", "Avatar-based virtual reception"],
    benefit: "Help your team respond faster and focus on higher-value work while retaining human oversight.",
  },
  "Financial Readiness": {
    overview: "Financial readiness means getting your records organized before important financial decisions or tax preparation.",
    audience: "Individuals, self-employed professionals and businesses.",
    useCases: ["Organize income and expenses", "Prepare receipts and tax records", "Review cash flow and reporting needs"],
    benefit: "Build a clearer financial picture and make it easier to work with a qualified tax or financial professional.",
  },
  "NFT Studio & Digital Assets": {
    overview: "An NFT is a unique blockchain token that can represent a digital item, credential or defined entitlement.",
    audience: "Creators, brands and service businesses.",
    useCases: ["Memberships and event tickets", "Digital collectibles and rewards", "Licensing and access credentials"],
    benefit: "Create new customer experiences and explore revenue models. Rights depend on the associated terms; demand and prices vary.",
    market: { label: "View current NFT market activity", href: "https://www.theblock.co/data/nft" },
  },
  "Seal Maker Studio": {
    overview: "A seal is a distinctive mark used to identify an organization or authenticate records where appropriate.",
    audience: "Businesses, trustees, ministries and creators.",
    useCases: ["Brand and organization identity", "Document and certificate design", "Digital seal artwork"],
    benefit: "Create a professional, recognizable mark. Whether a seal is legally needed depends on the document and applicable rules.",
  },
  "Hosting & Virtual Events": {
    overview: "Step inside Troo Town’s stadium to explore an immersive virtual venue for presentations, performances and meetings.",
    audience: "Event hosts, educators, artists and businesses.",
    useCases: ["Virtual concerts and showcases", "Workshops and conferences", "Client demonstrations and meetings"],
    benefit: "Reach audiences beyond a physical venue and explore ticketed experiences or sponsorships.",
  },
  "Digital Presence": {
    overview: "A digital presence connects your business to potential customers through a website, clear offers and useful online experiences.",
    audience: "Small businesses and independent professionals.",
    useCases: ["AI-assisted websites", "Service presentations", "Lead capture"],
    benefit: "Give customers a clear way to discover your business and take the next step.",
  },
  "Education & Community": {
    overview: "Learn, connect and create educational spaces. Our vision includes placing a virtual school in your own 3D world, where parents can teach alongside their children and support home education.",
    audience: "Families, homeschool educators, entrepreneurs and lifelong learners.",
    useCases: ["Imagine a virtual classroom for parent-led homeschooling", "Explore workshops and learning activities", "Connect with other learners and educational communities"],
    benefit: "Home education requirements vary across the 50 states. Parents remain responsible for meeting applicable requirements; a virtual school asset is not itself an accredited school or proof of compliance.",
    resource: { label: "Explore state-by-state home education requirements", href: "https://www.ed.gov/birth-grade-12-education/education-choice/state-regulation-of-private-and-home-schools" },
  },
  "YouTube": {
    overview: "Discover the TROOTHHURTZ ecosystem through videos, demonstrations and educational content.",
    audience: "Anyone exploring the platform.",
    useCases: ["Platform walkthroughs", "Educational discussions", "Service demonstrations"],
    benefit: "See how the tools and services fit together before getting started.",
  },
  "Consultations": {
    overview: "A consultation helps you identify your goals, clarify your needs and explore the services that fit your situation.",
    audience: "Individuals, entrepreneurs and organizations.",
    useCases: ["Discuss a business idea", "Plan a digital project", "Explore relevant platform services"],
    benefit: "Start with a focused conversation rather than trying to navigate every tool at once.",
  },
  "Mission Statement": {
    overview: "Discover the purpose of the TROOTHHURTZ ecosystem: education, entrepreneurship and tools for building a digital business.",
    audience: "Visitors interested in the community's purpose.",
    useCases: ["Learn our mission", "Explore the ecosystem", "Find your starting point"],
    benefit: "Understand the vision behind the platform and how its services connect.",
  },
  "Recording Studio": {
    overview: "Digital recording turns music, voice and other audio into editable media for production, distribution and creative projects.",
    audience: "Musicians, podcasters, producers and content creators.",
    useCases: ["Record music and voice content", "Develop podcasts and audio projects", "Explore distribution and virtual performances"],
    benefit: "Explore how your creative work can become a reusable digital asset and support new revenue opportunities.",
  },
};
