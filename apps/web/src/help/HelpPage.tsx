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
            <p>Enter moves and an optional comment, then hit save. Your new joseki will appear in practice sessions, and the comment will be displayed once it is completed.</p>
            <p>You can click existing joseki in the menu below to edit them, toggle them on/off in practice sessions, or remove them.</p>
            <p>Joseki can be created in named groups, and each group can be toggled on/off in practice sessions. This allows you to practice just the groups you'd like to focus on.</p>
            <p>All joseki are automatically mirrored, rotated, and played by both colors during practice sessions - no need to manually enter these variations.</p>
            <p>On small screens, only the corner of the board will be shown, and only joseki that fit in the corner will be listed.</p>
            <p className="mb-0">Lastly, setup stones let you set the board to a position before your joseki, for more complex studies!</p>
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
            <p>I suggest entering joseki you learn (and understand!) from lectures, books, and reviews. Put useful information in the comments about when you might use the joseki.</p>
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
