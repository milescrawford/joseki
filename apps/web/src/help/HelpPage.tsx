import type { ReactNode } from "react";

function Card({ border, title, center, children }: { border: string; title: string; center?: boolean; children: ReactNode }) {
  return (
    <div className={`card border-${border} mb-2`}>
      <div className="card-header h5">{title}</div>
      <div className={`card-body ${center ? "text-center" : ""}`}>{children}</div>
    </div>
  );
}

/** The Help page, carried over from the old site. */
export function HelpPage() {
  return (
    <>
      <div className="row g-2">
        <div className="col-sm-4">
          <Card border="info" title="Practice Screen">
            <p className="card-text">You always play black, and white leads half the time. Either side may pass to indicate tenuki. An incorrect move or pass will fail the attempt and display correct variations. Click the board to start the next attempt!</p>
            <p className="card-text">Score points for each move in a successful joseki, with multipliers for combos, unique joseki finished, and total joseki in your library. Practice everyday to keep your streak.</p>
            <p className="card-text">On small screens, only the corner of the board will be shown. Only joseki that fit in the corner will be practiced.</p>
          </Card>
        </div>
        <div className="col-sm-8">
          <Card border="info" title="Edit Screen">
            <p>Joseki Cat begins with just a few common joseki to get you started - adding your own is the whole point!</p>
            <p>Play stones on the board to enter a joseki move by move. Faded stones show the moves already in your library from that position. Use Pass / Tenuki when a player plays elsewhere. Back steps one move up the line, and Delete Branch removes the move that led to the current position, along with everything after it.</p>
            <p>When you reach the end of a joseki, tick End point and give it a name. Practice shows the name when you finish that joseki. Tick Start point to let practice begin from a position partway in, and choose your start points on the practice page. Notes let you add your own comments to any position.</p>
            <p>If two move orders lead to the same position, they share it, so there's no need to enter the rest of the joseki twice.</p>
            <p>Your start points and complete joseki are listed below the board. Click one to jump to it.</p>
            <p>All joseki are automatically mirrored, rotated, and played by both colors during practice sessions - no need to manually enter these variations.</p>
            <p>Every change is saved as you make it. When you're logged in, your joseki and today's score follow you between devices: switch to another phone or computer and it picks up where you left off.</p>
            <p className="mb-0">On small screens, only the corner of the board will be shown, and only joseki that fit in the corner will be listed.</p>
          </Card>
        </div>
      </div>
      <div className="row g-2">
        <div className="col-sm-6">
          <Card border="success" title="Motivation">
            <p>If you're like me, you can't remember a joseki the first time you learn it in a lecture or a game review. I wanted a place I could write down the joseki, fuseki, and other patterns I "should" know. Wouldn't it be great if that list also helped you practice, too?</p>
            <p>The other tools I found for practicing joseki had pre-made libraries that were full of variations I hadn't learned, and didn't want to understand yet. So I created Joseki Cat to practice just the joseki I wanted. Hopefully it helps you too!</p>
          </Card>
        </div>
        <div className="col-sm-6">
          <Card border="warning" title="How to Use">
            <p>Remember, just memorizing joseki isn't that helpful!</p>
            <p>I suggest entering joseki you learn (and understand!) from lectures, books, and reviews. Put useful information in the notes about when you might use the joseki.</p>
            <p>Then, do practice sessions in Joseki Cat in order to make sure they stay fresh in your mind.</p>
            <p>If you find that your sessions are nearly 100% correct, it's probably time to add some new joseki to your repertoire!</p>
          </Card>
        </div>
      </div>
      <div className="row g-2">
        <div className="col-sm-4">
          <Card border="danger" title="About">
            <p>Please send any and all feedback to: <a href="mailto:joseki@milescrawford.com">joseki@milescrawford.com</a></p>
            <p>Created by <a href="http://milescrawford.com">Miles Crawford</a></p>
            Big thanks to:
            <ul>
              <li>The excellent <a href="http://wgo.waltheri.net/">WGo.js</a> library, which powered the original board.</li>
              <li>Karin for the logo.</li>
              <li>Matt for technical advice.</li>
              <li><a href="https://robertchrist.com/">Robert Christ</a> for excellent contributions.</li>
            </ul>
          </Card>
        </div>
        <div className="col-sm-4">
          <Card border="info" title="Support and Contribute" center>
            <p>Github: <a href="https://github.com/milescrawford/joseki">https://github.com/milescrawford/joseki</a></p>
            <p>Donate: <a href="https://venmo.com/milesthemilos">Keep Joseki Cat running<br /><br /><img className="about-cat" src="/donate.png" alt="" /></a></p>
          </Card>
        </div>
        <div className="col-sm-4">
          <Card border="success" title="Hello" center>
            <img className="about-cat" src="/cat.png" alt="Joseki Cat" />
          </Card>
        </div>
      </div>
    </>
  );
}
