/** The Help page, carried over from the old site. */
export function HelpPage() {
  return (
    <div className="help-grid">
      <div className="card">
        <div className="card-header">Practice Screen</div>
        <p>You always play black, and white leads half the time. Either side may pass to indicate tenuki. An incorrect move or pass will fail the attempt and display correct variations. Click the board to start the next attempt!</p>
        <p>Score points for each move in a successful joseki, with multipliers for combos, unique joseki finished, and total joseki in your library. Practice everyday to keep your streak.</p>
        <p>On small screens, only the corner of the board will be shown. Only joseki that fit in the corner will be practiced.</p>
      </div>
      <div className="card wide">
        <div className="card-header">Edit Screen</div>
        <p>Joseki Cat begins with just a few common joseki to get you started - adding your own is the whole point!</p>
        <p>Enter moves and an optional comment, then hit save. Your new joseki will appear in practice sessions, and the comment will be displayed once it is completed.</p>
        <p>You can click existing joseki in the menu below to edit them, toggle them on/off in practice sessions, or remove them.</p>
        <p>Joseki can be created in named groups, and each group can be toggled on/off in practice sessions. This allows you to practice just the groups you'd like to focus on.</p>
        <p>All joseki are automatically mirrored, rotated, and played by both colors during practice sessions - no need to manually enter these variations.</p>
        <p>Lastly, setup stones let you set the board to a position before your joseki, for more complex studies!</p>
      </div>
      <div className="card success-outline half">
        <div className="card-header">Motivation</div>
        <p>If you're like me, you can't remember a joseki the first time you learn it in a lecture or a game review. I wanted a place I could write down the joseki, fuseki, and other patterns I "should" know. Wouldn't it be great if that list also helped you practice, too?</p>
        <p>The other tools I found for practicing joseki had pre-made libraries that were full of variations I hadn't learned, and didn't want to understand yet. So I created Joseki Cat to practice just the joseki I wanted. Hopefully it helps you too!</p>
      </div>
      <div className="card warning half">
        <div className="card-header">How to Use</div>
        <p>Remember, just memorizing joseki isn't that helpful!</p>
        <p>I suggest entering joseki you learn (and understand!) from lectures, books, and reviews. Put useful information in the comments about when you might use the joseki.</p>
        <p>Then, do practice sessions in Joseki Cat in order to make sure they stay fresh in your mind.</p>
        <p>If you find that your sessions are nearly 100% correct, it's probably time to add some new joseki to your repertoire!</p>
      </div>
      <div className="card danger-outline">
        <div className="card-header">About</div>
        <p>Please send any and all feedback to: <a href="mailto:joseki@milescrawford.com">joseki@milescrawford.com</a></p>
        <p>Created by <a href="http://milescrawford.com">Miles Crawford</a></p>
        Big thanks to:
        <ul>
          <li>The excellent <a href="http://wgo.waltheri.net/">WGo.js</a> library, which powered the original board.</li>
          <li>Karin for the logo.</li>
          <li>Matt for technical advice.</li>
          <li><a href="https://robertchrist.com/">Robert Christ</a> for excellent contributions.</li>
        </ul>
      </div>
      <div className="card center">
        <div className="card-header">Support and Contribute</div>
        <p>Github: <a href="https://github.com/milescrawford/joseki">https://github.com/milescrawford/joseki</a></p>
        <p>Donate: <a href="https://venmo.com/milesthemilos">Keep Joseki Cat running<br /><br /><img className="about-cat" src="/donate.png" alt="" /></a></p>
      </div>
      <div className="card success-outline center">
        <div className="card-header">Hello</div>
        <img className="about-cat" src="/cat.png" alt="Joseki Cat" />
      </div>
    </div>
  );
}
