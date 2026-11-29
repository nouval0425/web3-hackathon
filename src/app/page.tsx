import { LandingArchitecture, LandingFooter } from "@/components/LandingArchitecture";
import { LandingHero } from "@/components/LandingHero";

export default function LandingPage() {
  return (
    <div className="sg-landing">
      <LandingHero>
        <LandingArchitecture />
      </LandingHero>
      <LandingFooter />
    </div>
  );
}
