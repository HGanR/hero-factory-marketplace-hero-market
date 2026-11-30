import type { Metadata } from "next";
import type { ReactNode } from "react";
const image = "https://troothhurtz.app/images/troo-town-welcome-og.png";
const title = "TROO-TOWN™ Welcome Center | Your Digital Business Journey Begins Here";
const description = "Meet Reality, your digital business concierge. Explore digital real estate and discover business solutions for your goals.";
export const metadata: Metadata = {
 title, description,
 openGraph: { title, description, url: "https://mobile.troothhurtz.app/mobile.welcome", images: [{url:image,width:1200,height:630,alt:"TROO-TOWN Welcome Center featuring Reality"}] },
 twitter: {card:"summary_large_image",title,description,images:[image]}
};
export default function Layout({children}:{children:ReactNode}) {return children;}
